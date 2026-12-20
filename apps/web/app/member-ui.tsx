"use client";
import { useState, useEffect, useRef } from "react";
import {
  age,
  basics,
  badges,
  cities,
  denominations,
  empty,
  genders,
  intents,
  interests,
  orientations,
  progress,
  questions,
  safeText,
  type Draft,
} from "@mrl/shared/profile";
import "./member.css";
type Card = Draft & {
  id: string;
  badges: string[];
  liked: boolean;
  matched: boolean;
};
type Account = {
  local: boolean;
  active: boolean;
  draft: Draft;
  badges: string[];
  configured: boolean;
};
const headings = [
  "Let’s start with you",
  "Faith & community",
  "What are you looking for?",
  "How do you spend your time?",
  "Put a face to your story",
  "Start a conversation",
  "Where are you based?",
  "Choose who sees you",
  "Build trust your way",
];
const subtitles = [
  "Only your first name and gender appear on your card. You must be 18 or older.",
  "Meet people across Toronto's Nigerian Christian community. Only your denomination appears on your profile.",
  "Select all that reflect your plans.",
  "Pick a few favourites or continue without them.",
  "Add two to six different photos. The first will lead your profile.",
  "Answer at least one prompt. Leave out contact and congregation details.",
  "Use a broad area. Your coordinates stay on this device.",
  "Your congregation stays private regardless of this setting.",
  "Optional badges unlock video calls and Share Date. Browse, match and chat without any badge.",
];
const photo = (id: string) => "/api/member?photo=" + id;
async function request(op?: string, data?: unknown) {
  const res = await fetch(
    "/api/member",
    !op
      ? { cache: "no-store" }
      : data instanceof FormData
        ? { method: "POST", body: data }
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ op, data }),
          },
  );
  const payload = await res.json();
  if (data instanceof FormData && res.status === 503)
    throw Error("Photo screening unavailable. Nothing was published.");
  if (res.status === 503)
    throw Error("Temporarily unavailable. Please retry in a few seconds.");
  if (!res.ok || payload.error)
    throw Error(payload.error || "Please sign in again.");
  return payload;
}
function Chips({
  items,
  value,
  onChange,
}: {
  items: readonly string[];
  value: string | string[];
  onChange: (item: string) => void;
}) {
  return (
    <div className="chips">
      {items.map((x) => (
        <button
          type="button"
          key={x}
          aria-pressed={Array.isArray(value) ? value.includes(x) : value === x}
          onClick={() => onChange(x)}
        >
          {x}
        </button>
      ))}
    </div>
  );
}
function Select({
  label,
  items,
  value,
  change,
}: {
  label: string;
  items: readonly string[];
  value: string;
  change: (x: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => change(e.target.value)}>
        <option disabled value="">
          Choose one
        </option>
        {items.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
export default function Member({
  screen,
}: {
  screen: "onboarding" | "discover" | "safety";
}) {
  const [a, setA] = useState<Account>(),
    [d, setD] = useState<Draft>(empty),
    [step, setStep] = useState(0),
    [church, setChurch] = useState(""),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState(""),
    [cards, setCards] = useState<Card[]>([]),
    [code, setCode] = useState(""),
    [invite, setInvite] = useState(""),
    [qr, setQr] = useState(""),
    [file, setFile] = useState<File>(),
    [url, setUrl] = useState(""),
    [zoom, setZoom] = useState(0),
    [x, setX] = useState(0.5),
    [y, setY] = useState(0.5),
    [blur, setBlur] = useState(false),
    [chat, setChat] = useState(""),
    [messages, setMessages] = useState<{ mine: boolean; text: string }[]>([]),
    [message, setMessage] = useState(""),
    [reason, setReason] = useState("Harassment");
  const crop = useRef<HTMLCanvasElement>(null);
  function patch(values: Partial<Draft>) {
    setD((prev) => ({ ...prev, ...values }));
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setNote("");
    try {
      await fn();
    } catch (e) {
      setNote(
        e instanceof Error && e.message.length < 120
          ? e.message
          : "Please retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function load(first = false) {
    const account: Account = await request();
    setA(account);
    setD(account.draft);
    if (first && account.active) setStep(8);
    if (screen === "discover" && account.active) {
      setCards([]);
      setCards((await request("browse")).cards);
    }
  }
  useEffect(() => {
    void run(() => load(true));
  }, []);
  useEffect(() => {
    if (!file) return;
    const link = URL.createObjectURL(file);
    setUrl(link);
    return () => URL.revokeObjectURL(link);
  }, [file]);
  useEffect(() => {
    if (!url || !file) return;
    const img = new Image();
    img.onload = () => {
      const ctx = crop.current?.getContext("2d");
      if (!ctx) return;
      const w = Math.min(img.width, img.height * 0.8) / (1 + zoom),
        h = w * 1.25;
      ctx.filter = blur ? "blur(10px)" : "none";
      ctx.drawImage(
        img,
        (img.width - w) * x,
        (img.height - h) * y,
        w,
        h,
        0,
        0,
        320,
        400,
      );
    };
    img.src = url;
    return () => {
      img.onload = null;
    };
  }, [file, url, zoom, x, y, blur]);
  const score = progress(d);
  function next() {
    setNote("");
    if (step === 0 && !basics.safeParse(d).success)
      return setNote(
        age(d.dob) < 18
          ? "Enter a valid birth date. You must be 18 or older."
          : "Enter your first name, gender and orientation.",
      );
    if (step === 1 && !d.denomination)
      return setNote("Choose your denomination.");
    if (step === 2 && !d.intents.length)
      return setNote("Choose at least one intention.");
    if (step === 4 && d.photos.length < 2)
      return setNote("Add two photos to continue.");
    if (
      step === 5 &&
      !d.prompts.every((p) => safeText.safeParse(p.answer).success)
    )
      return setNote(
        "Answer each prompt without contact or congregation details.",
      );
    if (step === 6 && !d.city)
      return setNote("Select an area or choose Greater Toronto Area.");
    if (step === 7)
      return void run(async () => {
        await request("save", { ...d, church: church.trim() || undefined });
        setChurch("");
        await load();
        setStep(8);
        window.scrollTo(0, 0);
      });
    setStep(step + 1);
    window.scrollTo(0, 0);
  }
  function toggle(key: "intents" | "interests", v: string) {
    patch({
      [key]: d[key].includes(v)
        ? d[key].filter((x) => x !== v)
        : [...d[key], v],
    });
  }
  function addPhoto(demo = false) {
    void run(async () => {
      const body = new FormData();
      if (demo) body.set("demo", "illustration");
      else if (file) body.set("photo", file);
      for (const [key, val] of Object.entries({
        x,
        y,
        zoom,
        blur: blur ? "yes" : "no",
      }))
        body.set(key, String(val));
      const r = await request("upload", body);
      patch({ photos: [...d.photos, r.id] });
      setFile(undefined);
      setZoom(0);
      setBlur(false);
    });
  }
  function locate() {
    if (!navigator.geolocation) return setNote("Choose your area manually.");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const points = [
          [43.65, -79.38],
          [43.77, -79.25],
          [43.59, -79.64],
          [43.9, -78.86],
          [43.73, -79.76],
          [43.85, -79.33],
          [43.84, -79.5],
          [43.85, -79.02],
          [43.84, -79.09],
          [43.45, -79.69],
          [43.9, -78.94],
          [43.88, -79.44],
          [43.52, -79.88],
          [43.33, -79.8],
        ];
        const distances = points.map(([lat, lon]) =>
          Math.hypot(lat - coords.latitude, (lon - coords.longitude) * 0.73),
        );
        const near = Math.min(...distances);
        if (near < 0.2) {
          patch({ city: cities[distances.indexOf(near)] });
          setNote("Confirm this approximate area before continuing.");
        } else setNote("We couldn't suggest a GTA area. Choose manually.");
      },
      () => setNote("Location is optional. Choose an area manually."),
      { timeout: 7000 },
    );
  }
  async function scan(f: File) {
    const image = await createImageBitmap(f, { resizeWidth: 650 });
    const el = document.createElement("canvas");
    el.width = image.width;
    el.height = image.height;
    const ctx = el.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    image.close();
    const result = (await import("jsqr")).default(
      ctx.getImageData(0, 0, el.width, el.height).data,
      el.width,
      el.height,
    );
    if (!result) throw Error("Could not read QR. Paste the code instead.");
    setCode(result.data);
  }
  const control = (
    <label className="switch">
      <input
        type="checkbox"
        checked={d.hide}
        onChange={(e) => patch({ hide: e.target.checked })}
      />{" "}
      Hide from my church
    </label>
  );
  const safety = (
    <>
      <h1>Safety centre</h1>
      <h3>Need help now?</h3>
      <p>
        For immediate danger in Canada, call <a href="tel:911">911</a>. For
        local support, visit <a href="https://211ontario.ca/">211 Ontario</a> or
        call <a href="tel:211">211</a>.
      </p>
      <h3>Meet in public</h3>
      <p>
        Tell a trusted person where you’re going. Arrange your own ride. Keep
        money, ID and one-time codes private. Badges cannot guarantee safety.
      </p>
      <h3>Report or block</h3>
      <p>
        In Discover, open Safety on a profile. Choose a reason and send a
        report, or block to end contact. Save relevant details privately.
        Reports are queued for review. This is not an emergency service.
      </p>
      {a && (
        <>
          {control}
          <button
            onClick={() =>
              run(async () => {
                await request("privacy", { hide: d.hide });
                await load();
                setNote("Preference saved.");
              })
            }
          >
            Save privacy settings
          </button>
          {a.configured && (
            <button
              className="secondary"
              onClick={() =>
                run(async () => {
                  await request("privacy", { hide: d.hide, remove: true });
                  await load();
                  setNote("Private entry removed.");
                })
              }
            >
              Remove private congregation
            </button>
          )}
        </>
      )}
      <a href="/onboarding">Manage profile</a>
    </>
  );
  const wizard = (
    <>
      <div className="eyeline">
        <span>STEP {step + 1} / 9</span>
        <span>{score.score}% complete</span>
      </div>
      <progress value={step + 1} max={9} />
      <h1>{headings[step]}</h1>
      <p>{subtitles[step]}</p>
      {step === 0 && (
        <>
          <label>
            First name
            <input
              maxLength={35}
              autoComplete="given-name"
              value={d.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <label>
            Date of birth
            <input
              type="date"
              disabled={a?.active}
              value={d.dob}
              onChange={(e) => patch({ dob: e.target.value })}
            />
          </label>
          <Select
            label="Gender"
            items={genders}
            value={d.gender}
            change={(gender) => patch({ gender })}
          />
          <Select
            label="Orientation · private"
            items={orientations}
            value={d.orientation}
            change={(orientation) => patch({ orientation })}
          />
        </>
      )}
      {step === 1 && (
        <>
          <Chips
            items={denominations}
            value={d.denomination}
            onChange={(denomination) => patch({ denomination })}
          />
          <label>
            Private congregation · optional
            <input
              type="password"
              autoComplete="off"
              maxLength={100}
              value={church}
              onChange={(e) => setChurch(e.target.value)}
              placeholder={
                a?.configured
                  ? "Saved · leave blank to keep"
                  : "Enter the local branch name"
              }
            />
          </label>
          <p>
            Encrypted and used only for hiding. Use the same branch spelling as
            other members.
          </p>
        </>
      )}
      {step === 2 && (
        <Chips
          items={intents}
          value={d.intents}
          onChange={(v) => toggle("intents", v)}
        />
      )}
      {step === 3 && (
        <Chips
          items={interests}
          value={d.interests}
          onChange={(v) => toggle("interests", v)}
        />
      )}
      {step === 4 && (
        <>
          <div className="gallery">
            {d.photos.map((id, i) => (
              <div key={id}>
                <img src={photo(id)} alt={"Photo " + (i + 1)} />
                <div className="row">
                  {i > 0 && (
                    <button
                      aria-label={"Move photo " + (i + 1) + " earlier"}
                      onClick={() => {
                        const arr = [...d.photos];
                        [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]];
                        patch({ photos: arr });
                      }}
                    >
                      ←
                    </button>
                  )}
                  <button
                    aria-label={"Remove photo " + (i + 1)}
                    onClick={() =>
                      patch({ photos: d.photos.filter((p) => p !== id) })
                    }
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}
          </div>
          {d.photos.length < 6 && (
            <>
              <label>
                Choose a photo · JPEG or PNG, up to 3.8 MB
                <input
                  type="file"
                  accept="image/jpeg,image/png"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && f.size <= 3800000) setFile(f);
                    else setNote("Choose a smaller photo.");
                  }}
                />
              </label>
              {file && (
                <>
                  <canvas width="320" height="400" ref={crop} />
                  {[zoom, x, y].map((n, i) => (
                    <label key={i}>
                      {["Zoom", "Horizontal crop", "Vertical crop"][i]}
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={n}
                        onChange={(e) =>
                          [setZoom, setX, setY][i](Number(e.target.value))
                        }
                      />
                    </label>
                  ))}
                  <label>
                    <input
                      type="checkbox"
                      checked={blur}
                      onChange={(e) => setBlur(e.target.checked)}
                    />{" "}
                    Blur this photo
                  </label>
                  <button onClick={() => addPhoto()}>
                    Crop &amp; check photo
                  </button>
                </>
              )}
              {a?.local && (
                <>
                  <p>
                    Test mode. Personal uploads stay blocked until screening is
                    configured.
                  </p>
                  <button className="secondary" onClick={() => addPhoto(true)}>
                    Add sample illustration
                  </button>
                </>
              )}
            </>
          )}
        </>
      )}
      {step === 5 && (
        <>
          {d.prompts.map((p, i) => (
            <div key={i}>
              <Select
                label="Prompt"
                items={questions}
                value={p.question}
                change={(question) =>
                  patch({
                    prompts: d.prompts.map((q, j) =>
                      j === i ? { ...q, question } : q,
                    ),
                  })
                }
              />
              <label>
                Your answer
                <textarea
                  maxLength={240}
                  value={p.answer}
                  onChange={(e) =>
                    patch({
                      prompts: d.prompts.map((q, j) =>
                        j === i ? { ...q, answer: e.target.value } : q,
                      ),
                    })
                  }
                />
              </label>
              {i > 0 && (
                <button
                  className="secondary"
                  onClick={() =>
                    patch({ prompts: d.prompts.filter((_, j) => j !== i) })
                  }
                >
                  Remove prompt
                </button>
              )}
            </div>
          ))}
          {d.prompts.length < 3 && (
            <button
              className="secondary"
              onClick={() =>
                patch({
                  prompts: [
                    ...d.prompts,
                    { question: questions[d.prompts.length], answer: "" },
                  ],
                })
              }
            >
              Add a prompt
            </button>
          )}
        </>
      )}
      {step === 6 && (
        <>
          <button className="secondary" onClick={locate}>
            Suggest my area
          </button>
          <Select
            label="Area"
            value={d.city}
            items={cities}
            change={(city) => patch({ city })}
          />
        </>
      )}
      {step === 7 && (
        <>
          {control}
          <p>
            {church || a?.configured
              ? "When either person opts in, matching private entries hide both profiles."
              : "Hiding needs a private entry. Without one, we can’t identify people from your congregation."}{" "}
            This relies on accurate self-reporting.
          </p>
          <p>Saving makes your approved profile discoverable.</p>
        </>
      )}
      {step === 8 && (
        <>
          {a?.local && (
            <p className="notice">Simulation · no real identity checks</p>
          )}
          <a className="primary" href="/discover">
            Continue without more checks →
          </a>
          {(Object.keys(badges) as (keyof typeof badges)[]).map((k) => (
            <article key={k}>
              <h3>
                {badges[k]} {a?.badges.includes(badges[k]) ? "✓" : ""}
              </h3>
              <p>
                {k === "selfie"
                  ? "A live selfie check, without an ID."
                  : k === "id"
                    ? "A hosted government ID and selfie check. We never receive your ID image."
                    : "Use a single-use partner QR or get two independent vouches from verified members."}
              </p>
              {k !== "community" && !a?.badges.includes(badges[k]) && (
                <button
                  className="secondary"
                  onClick={() =>
                    run(async () => {
                      const r = await request("verify", k);
                      if (r.url) window.location.assign(r.url);
                      else await load();
                    })
                  }
                >
                  {a?.local ? "Simulate " : "Start or check "}
                  {badges[k]}
                </button>
              )}
              {k === "community" && (
                <>
                  <button
                    onClick={() =>
                      run(async () => {
                        const r = await request("invite");
                        setInvite(r.code);
                        setQr(await (await import("qrcode")).toDataURL(r.code));
                      })
                    }
                  >
                    Request vouches
                  </button>
                  {invite && (
                    <>
                      <img alt="Your private vouch invitation" src={qr} />
                      <button
                        className="secondary"
                        onClick={() => navigator.clipboard.writeText(invite)}
                      >
                        Copy invite
                      </button>
                    </>
                  )}
                  <label>
                    Scan a code
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void run(() => scan(f));
                      }}
                    />
                  </label>
                  <label>
                    Partner code or vouch invitation
                    <input
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </label>
                  {a?.local && (
                    <button
                      className="secondary"
                      onClick={() =>
                        run(async () => setCode((await request("demo")).code))
                      }
                    >
                      Generate test partner code
                    </button>
                  )}
                  <button
                    disabled={!code}
                    onClick={() =>
                      run(async () => {
                        await request("redeem", code);
                        setCode("");
                        await load();
                        setNote("Code accepted.");
                      })
                    }
                  >
                    {code.startsWith("invite.")
                      ? "Vouch for this member"
                      : "Redeem partner code"}
                  </button>
                </>
              )}
            </article>
          ))}
          <button className="secondary" onClick={() => setStep(0)}>
            Edit profile
          </button>
        </>
      )}
      <p className="hint">{score.nudge}</p>
      {step < 8 && (
        <div className="row">
          {step > 0 && (
            <button
              className="secondary"
              onClick={() => {
                setStep(step - 1);
                setNote("");
              }}
            >
              Back
            </button>
          )}
          <button onClick={next}>
            {step === 7 ? "Save profile" : "Continue"}
          </button>
        </div>
      )}
    </>
  );
  async function conversation(target: string, send = false) {
    const r = await request("chat", {
      target,
      message: send ? message : undefined,
    });
    setChat(target);
    setMessages(r.messages);
    setMessage("");
  }
  const discover = (
    <>
      <h1>Discover</h1>
      {!a?.active ? (
        <a href="/onboarding">Complete your profile to browse</a>
      ) : !cards.length ? (
        <p>No eligible profiles right now. Check back soon.</p>
      ) : (
        cards.map((p) => (
          <article key={p.id}>
            <img src={photo(p.photos[0])} alt="Profile" />
            <h2>{p.name}</h2>
            <p>
              {p.city} · {p.denomination}
            </p>
            <p>{p.badges.join(" · ")}</p>
            <p>{p.intents.join(" · ")}</p>
            <strong>{p.prompts[0].question}</strong>
            <p>{p.prompts[0].answer}</p>
            {p.matched ? (
              <button onClick={() => run(() => conversation(p.id))}>
                Open chat
              </button>
            ) : (
              <button
                disabled={p.liked}
                onClick={() =>
                  run(async () => {
                    await request("like", { target: p.id });
                    await load();
                  })
                }
              >
                {p.liked ? "Liked" : "Like"}
              </button>
            )}
            {chat === p.id && (
              <>
                {messages.map((m, i) => (
                  <p key={i}>
                    {m.mine ? "You" : p.name} · {m.text}
                  </p>
                ))}
                <label>
                  Message
                  <input
                    maxLength={240}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                  />
                </label>
                <button onClick={() => run(() => conversation(p.id, true))}>
                  Send
                </button>
              </>
            )}
            <details>
              <summary>Safety</summary>
              <Select
                label="Report reason"
                items={[
                  "Harassment",
                  "Impersonation",
                  "Underage",
                  "Scam",
                  "Unsafe image",
                  "Other",
                ]}
                value={reason}
                change={setReason}
              />
              {["report", "block"].map((op) => (
                <button
                  className="secondary"
                  key={op}
                  onClick={() =>
                    run(async () => {
                      await request(op, { target: p.id, reason });
                      await load();
                      setNote(
                        op === "block" ? "Blocked." : "Report submitted.",
                      );
                    })
                  }
                >
                  {op === "block" ? "Block" : "Send report"}
                </button>
              ))}
            </details>
          </article>
        ))
      )}
    </>
  );
  return (
    <main className="member">
      <header>
        <a href="/">♡ Meet Right Love</a>
        <a href="/safety">Safety centre</a>
      </header>
      <section>
        <fieldset disabled={busy}>
          {screen === "safety" ? (
            safety
          ) : !a ? (
            <p>
              {busy
                ? "Loading…"
                : "Sign in and confirm both contacts to continue."}
            </p>
          ) : screen === "discover" ? (
            discover
          ) : (
            wizard
          )}
        </fieldset>
        {note && <p role="status">{note}</p>}
      </section>
      <footer>
        <a href="/">Account</a>
        <a href="/onboarding">Profile</a>
        <a href="/discover">Discover</a>
      </footer>
    </main>
  );
}
