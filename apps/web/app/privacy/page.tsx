import "../member.css";
export default function Policy() {
  return (
    <main className="member guide">
      <header>
        <a href="/">Meet Right Love</a>
      </header>
      <section>
        <p className="eyeline">PREVIEW · VERSION 1</p>
        <h1>Privacy & retention</h1>
        <p>
          Use fictional information only in this preview. This draft needs legal
          review and a privacy contact before the beta.
        </p>
        <h2>Your profile</h2>
        <p>
          We use your contact confirmations and date of birth for access, and
          your profile, city, intentions and photos to suggest introductions.
          Eligible members can see your profile. Your optional congregation is
          encrypted separately. It is never shown on your profile or included in
          the standard export. Erase it in Account at any time.
        </p>
        <h2>Safety and verification</h2>
        <p>
          We use reports, media hashes, message safety flags, a random
          first-party device identifier and activity statistics for abuse
          prevention. A shared browser alone is not proof of misconduct. You can
          appeal in Account. Verification is optional. We do not accept raw ID
          images in the app. Before enabling an ID provider, we require
          immediate deletion of ID images after verification.
        </p>
        <h2>Cookies and providers</h2>
        <p>
          Essential cookies support authentication, fraud prevention and
          consent. Optional pseudonymous analytics cover signup, dashboard and
          sign-out only. Change your choice below. We do not sell personal data
          or share it for targeted advertising. Vercel and Supabase process
          preview data. Live billing and external verification are disabled.
        </p>
        <h2>Your choices</h2>
        <p>
          Correct your profile in onboarding. Request a copy of your information
          or deletion in Account. Deletion closes access immediately and targets
          removal from live storage within 30 days. Inactive accounts are
          scheduled for deletion after 12 months. Expiring backup copies may
          remain until rotation. Date links expire within 72 hours. Recipients
          may keep copies you share.
        </p>
        <a href="/account">Account controls →</a>
      </section>
    </main>
  );
}
