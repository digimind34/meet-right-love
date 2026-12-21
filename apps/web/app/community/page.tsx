import { denominations, intents } from "@mrl/shared/profile";
import "../member.css";
export const metadata = { title: "Community guide · Meet Right Love" };
const glossary = {
  RCCG: "The Redeemed Christian Church of God.",
  "Winners Chapel": "Also known as Living Faith Church.",
  CCC: "Celestial Church of Christ.",
  Catholic: "For members of the Catholic Church.",
  Anglican: "For Christians in the Anglican tradition.",
  Other:
    "Choose this for another Christian tradition. Two people choosing Other may have different traditions.",
};
export default function Community() {
  return (
    <main className="member guide">
      <header>
        <a href="/">♡ Meet Right Love</a>
        <a href="/discover">Discover</a>
      </header>
      <section>
        <p className="eyeline">GREATER TORONTO AREA</p>
        <h1>Faith in common. Room for your story.</h1>
        <p>
          Meet Nigerian Christian adults across the GTA. Tell people what you
          hope to build, whether you’re settling into a new city or considering
          a relationship across borders.
        </p>
        <a href="/onboarding">Shape your profile →</a>
      </section>
      <section>
        <h2>What are you open to?</h2>
        <ul className="goals">
          {intents.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
        <p>
          Pick all that fit. A long-distance label tells others you’re open to a
          connection from Nigeria. It doesn’t change your search area.
        </p>
        <h2>Denomination guide</h2>
        <dl>
          {denominations.map((d) => (
            <div key={d}>
              <dt>{d}</dt>
              <dd>{glossary[d]}</dd>
            </div>
          ))}
        </dl>
        <h2 id="compatibility">How compatibility works</h2>
        <p>
          Shared intentions count for up to 45 points. We divide the labels you
          share by all the distinct labels you both chose. The same named
          denomination adds 30. Nearby cities add up to 25, falling to zero at
          about 100 km. We use city centres.
        </p>
        <p>
          Badges and active boosts can move a profile up the list without
          changing its score. A score can help start a conversation. Only you
          can decide whether to take it further.
        </p>
        <h2>Same faith, separate circles</h2>
        <p>
          Your denomination appears on your profile. Your optional congregation
          stays private. With matching private entries, either person’s hide
          setting keeps you out of each other’s results and inboxes, even with a
          boost. Hiding starts on. Missing or differently spelled entries can
          prevent a match between congregations.
        </p>
        <a href="/safety">Manage church privacy →</a>
      </section>
      <section>
        <h2>What a badge tells you</h2>
        <dl>
          <dt>Real Person</dt>
          <dd>A selfie liveness check.</dd>
          <dt>ID Verified</dt>
          <dd>A government ID and selfie check.</dd>
          <dt>Community Vouched</dt>
          <dd>
            A single-use partner credential or two endorsements from verified
            members.
          </dd>
        </dl>
        <p>
          Badges are optional. You can browse, match and chat without one. Test
          badges in the preview are simulated. A badge never guarantees
          someone’s intentions.
        </p>
        <h2>Meet on your terms</h2>
        <p>
          Keep early conversations in the app. Meet in public, tell someone you
          trust and never send money or login codes. Open Safety on a card or in
          a chat to report a concern or block contact.
        </p>
        <a href="/safety">Visit the safety centre →</a>
      </section>
      <footer>
        <a href="/">Account</a>
        <a href="/onboarding">Profile</a>
        <a href="/discover">Discover</a>
      </footer>
    </main>
  );
}
