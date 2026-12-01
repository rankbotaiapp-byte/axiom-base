import type { Metadata } from "next";
import { LegalCallout, LegalDocument, LegalSection } from "@/components/legal/LegalDocument";
import {
  LEGAL_BUSINESS,
  PRIVACY_MOBILE_SHARING_CLAUSE,
  SMS_OPT_OUT_KEYWORDS,
  SMS_PROGRAM_NAME,
} from "@/lib/axiom/legal-notices";

export const metadata: Metadata = {
  title: "Privacy Policy · Gear Guardian LLC (Axiom)",
  description:
    "How Gear Guardian LLC (DBA Axiom) collects, uses, and protects information, including SMS opt-in data, STOP/HELP keywords, and our no-sharing policy for mobile information.",
  alternates: { canonical: "https://rankbotapp.com/privacy" },
  robots: { index: true, follow: true },
};

export default function PrivacyPage() {
  return (
    <LegalDocument
      title="Privacy Policy"
      intro={
        <p>
          This Privacy Policy explains how {LEGAL_BUSINESS.entityLong} (&ldquo;Axiom,&rdquo; &ldquo;we,&rdquo;
          &ldquo;us&rdquo;) collects, uses, and protects information when you visit{" "}
          <a className="text-cyan-300 underline" href={LEGAL_BUSINESS.website}>
            {LEGAL_BUSINESS.websiteLabel}
          </a>{" "}
          (including www.rankbotapp.com), use a storefront hosted by Axiom, or interact with our SMS and voice
          programs.
        </p>
      }
    >
      <LegalSection id="collect" title="1. Information we collect">
        <p>
          We collect business and personal contact details that you submit through web forms, booking widgets, SMS
          messages, or voice calls, including:
        </p>
        <ul>
          <li>Name and company name</li>
          <li>Email address</li>
          <li>Phone number</li>
          <li>Service inquiry details (for example, job type, urgency, address or service area, and notes)</li>
          <li>IP address</li>
          <li>Device and browser metadata (for example, browser type, operating system, and referring page)</li>
        </ul>
        <p>
          We also record whether you gave SMS consent, plus the date, time, and page where you gave it, so we can prove
          and honor your choices. Card payments are processed by Stripe. We never store full card numbers.
        </p>
      </LegalSection>

      <LegalSection id="use" title="2. How we use information">
        <p>We use the information we collect to:</p>
        <ul>
          <li>Deliver automated 24/7 booking confirmations and appointment updates</li>
          <li>Send missed-call text-backs when a call to a business using Axiom goes unanswered</li>
          <li>Send quote follow-ups you requested</li>
          <li>Create and deliver interactive storefront previews you requested</li>
          <li>Onboard and administer customer accounts</li>
          <li>Process billing and payments through Stripe</li>
          <li>Provide customer support and respond to your requests</li>
          <li>Keep the service secure, prevent fraud, and meet legal obligations</li>
        </ul>
      </LegalSection>

      <LegalCallout title="Mobile & SMS privacy">
        <p>{PRIVACY_MOBILE_SHARING_CLAUSE}</p>
      </LegalCallout>

      <LegalSection id="sms" title="3. SMS program terms, frequency & opt-out">
        <p>
          <strong>Program name:</strong> {SMS_PROGRAM_NAME} (by {LEGAL_BUSINESS.entity}).
        </p>
        <p>
          <strong>What you&rsquo;ll receive:</strong> account alerts, booking confirmations and updates, missed-call
          text-backs, quote follow-ups, and storefront demo previews that you requested.
        </p>
        <p>
          <strong>Message frequency:</strong> Message frequency varies based on user interaction, appointment activity,
          and requested previews.
        </p>
        <p>
          <strong>Carrier charges:</strong> Message and data rates may apply.
        </p>
        <p>
          <strong>Help:</strong> Reply HELP for assistance or contact{" "}
          <a className="text-cyan-300 underline" href={`mailto:${LEGAL_BUSINESS.email}`}>
            {LEGAL_BUSINESS.email}
          </a>{" "}
          or{" "}
          <a className="text-cyan-300 underline" href={LEGAL_BUSINESS.phoneHref}>
            {LEGAL_BUSINESS.phone}
          </a>
          .
        </p>
        <p>
          <strong>Opt-out:</strong> You can cancel SMS messages at any time by replying <strong>STOP</strong>. We also
          honor{" "}
          {SMS_OPT_OUT_KEYWORDS.filter((word) => word !== "STOP").map((word, index, list) => (
            <span key={word}>
              <strong>{word}</strong>
              {index < list.length - 2 ? ", " : index === list.length - 2 ? ", or " : ""}
            </span>
          ))}
          . When we receive any of these keywords, we immediately stop sending messages to that number and log the
          opt-out. You may receive one final message confirming the opt-out. To opt back in, reply START.
        </p>
        <p>Carriers are not liable for delayed or undelivered messages. Consent to receive texts is not a condition of any purchase.</p>
      </LegalSection>

      <LegalSection id="security" title="4. Data security, retention & subprocessors">
        <p>
          Information is encrypted in transit and at rest. It is processed only by the infrastructure providers we use
          to run the service, and only to operate the service:
        </p>
        <ul>
          <li>
            <strong>Supabase</strong> (database and authentication)
          </li>
          <li>
            <strong>Vercel</strong> (website hosting)
          </li>
          <li>
            <strong>Twilio</strong> (SMS and voice delivery)
          </li>
          <li>
            <strong>Resend</strong> (transactional email)
          </li>
          <li>
            <strong>Stripe</strong> (payments and billing)
          </li>
        </ul>
        <p>
          <strong>We never sell or rent your personal information.</strong> We keep information only as long as needed
          to provide the service, honor opt-outs, resolve disputes, and meet legal obligations. Opt-out records are kept
          so we do not text you again.
        </p>
      </LegalSection>

      <LegalSection id="rights" title="5. Your rights & choices">
        <p>
          You may ask to access, correct, or delete your personal information by emailing{" "}
          <a className="text-cyan-300 underline" href={`mailto:${LEGAL_BUSINESS.email}`}>
            {LEGAL_BUSINESS.email}
          </a>
          . We will verify your request and respond within the time required by law. Residents of California and other
          states with privacy laws may use the same address to exercise their rights. You can stop marketing email at
          any time with the unsubscribe link in the message. You can stop texts at any time by replying STOP.
        </p>
      </LegalSection>

      <LegalSection id="children" title="6. Children">
        <p>Axiom is a business service and is not directed to children under 13. We do not knowingly collect their information.</p>
      </LegalSection>

      <LegalSection id="changes" title="7. Changes to this policy">
        <p>
          We may update this policy from time to time. We will post the new version on this page with a new effective
          date. Material changes to our SMS program will never reduce the opt-out rights described above.
        </p>
      </LegalSection>
    </LegalDocument>
  );
}
