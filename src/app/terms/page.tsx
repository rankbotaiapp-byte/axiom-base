import type { Metadata } from "next";
import { LegalCallout, LegalDocument, LegalSection } from "@/components/legal/LegalDocument";
import {
  LEGAL_BUSINESS,
  PRIVACY_MOBILE_SHARING_CLAUSE,
  SMS_OPT_OUT_KEYWORDS,
  SMS_PROGRAM_NAME,
  TERMS_AUTOPILOT_LIABILITY_CLAUSE,
} from "@/lib/axiom/legal-notices";

export const metadata: Metadata = {
  title: "Terms & Conditions · Gear Guardian LLC (Axiom)",
  description:
    "SMS messaging terms (STOP/HELP), $1 trial and subscription terms, Stripe Connect platform fee, and tenant acceptable use for Gear Guardian LLC (DBA Axiom).",
  alternates: { canonical: "https://rankbotapp.com/terms" },
  robots: { index: true, follow: true },
};

const keywordList = SMS_OPT_OUT_KEYWORDS.join(", ");

export default function TermsPage() {
  return (
    <LegalDocument
      title="Terms & Conditions"
      intro={
        <p>
          These Terms &amp; Conditions (&ldquo;Terms&rdquo;) govern your use of{" "}
          <a className="text-cyan-300 underline" href={LEGAL_BUSINESS.website}>
            {LEGAL_BUSINESS.websiteLabel}
          </a>
          , storefronts hosted by Axiom, and the Axiom software, SMS, and voice services provided by{" "}
          {LEGAL_BUSINESS.entityLong}. By using the services you agree to these Terms and to our{" "}
          <a className="text-cyan-300 underline" href="/privacy">
            Privacy Policy
          </a>
          .
        </p>
      }
    >
      <LegalSection id="sms" title="1. SMS messaging terms & conditions">
        <p>
          <strong>Program name:</strong> {SMS_PROGRAM_NAME}, operated by {LEGAL_BUSINESS.entity}.
        </p>
        <p>
          <strong>Program description:</strong> account alerts, storefront demo previews, 24/7 booking confirmations
          and updates, quote follow-ups, and missed-call text-back notifications.
        </p>
        <p>
          <strong>Consent:</strong> You receive texts only after you give consent, for example by checking the
          unchecked SMS consent box on a web form or by texting our number first. Consent is not a condition of any
          purchase. You must be the subscriber or authorized user of the mobile number you provide.
        </p>
        <p>
          <strong>Message frequency varies.</strong> Message and data rates may apply.
        </p>
        <p>
          <strong>Reply HELP for help.</strong> You can also contact{" "}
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
          <strong>Reply STOP to opt out.</strong> STOP is our designated opt-out method. We also honor {keywordList}.
          When we receive any of these, we stop sending messages to that number right away and log the opt-out. You may
          get one final message confirming it. Reply START to opt back in.
        </p>
        <p>
          <strong>Carrier disclaimer:</strong> Wireless carriers are not liable for delayed or undelivered messages.
          Supported carriers may change without notice.
        </p>
        <p>
          <strong>Privacy:</strong> {PRIVACY_MOBILE_SHARING_CLAUSE} See our{" "}
          <a className="text-cyan-300 underline" href="/privacy">
            Privacy Policy
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection id="subscription" title="2. SaaS subscription & trial terms">
        <ul>
          <li>
            <strong>$1 trial:</strong> $1.00 unlocks your Axiom storefront for 14 days, or until Axiom delivers your
            first verified lead, whichever comes first.
          </li>
          <li>
            <strong>Conversion:</strong> After the trial, your plan converts to a <strong>$150/month</strong> flat
            subscription that renews monthly until you cancel. You may instead buy a <strong>$1,500</strong> one-time
            lifetime license with no monthly bill.
          </li>
          <li>
            <strong>Platform fee:</strong> Online bookings paid by card through Stripe Connect include a{" "}
            <strong>1.5%</strong> platform transaction fee collected by {LEGAL_BUSINESS.entity}. Cash and check
            payments logged in the field carry no platform fee.
          </li>
          <li>
            <strong>Cancellation:</strong> You can cancel yourself at any time from Billing in your Axiom dashboard
            before the next renewal date. Cancellation stops future charges.
          </li>
          <li>
            <strong>Refunds:</strong> Except where the law requires otherwise, trial, subscription, license, and
            platform fees are not refundable once charged.
          </li>
        </ul>
      </LegalSection>

      <LegalCallout title="Tenant acceptable use & TCPA compliance">
        <p>
          Businesses that use Axiom&rsquo;s SMS or voice tools may message <strong>only</strong> customers who have
          given that business valid prior express consent to be contacted. Uploading purchased, rented, scraped, or
          cold contact lists into Axiom&rsquo;s SMS system is prohibited.
        </p>
      </LegalCallout>

      <LegalSection id="acceptable-use" title="3. Tenant acceptable use & indemnification">
        <p>If you are a business (&ldquo;Tenant&rdquo;) using Axiom to communicate with your customers, you agree that:</p>
        <ul>
          <li>
            You will send SMS messages and place calls through Axiom only to people who gave your business valid prior
            express consent (and prior express written consent where the law requires it).
          </li>
          <li>
            You will not upload or message scraped, purchased, rented, or cold lists, and you will not use Axiom for
            unsolicited marketing.
          </li>
          <li>
            You will honor every opt-out request and will not try to bypass Axiom&rsquo;s STOP handling, quiet hours, or
            suppression lists.
          </li>
          <li>
            You will comply with the Telephone Consumer Protection Act (TCPA), FCC rules, CTIA guidelines, carrier A2P
            10DLC policies, CAN-SPAM, and all applicable state laws.
          </li>
          <li>
            You will not send content that is illegal, deceptive, hateful, or related to prohibited categories (such as
            cannabis, firearms sales, high-risk lending, or third-party lead generation).
          </li>
        </ul>
        <p>
          <strong>Indemnification.</strong> You agree to defend, indemnify, and hold harmless {LEGAL_BUSINESS.entity},
          its members, officers, and agents from any claims, damages, fines, penalties, losses, and costs (including
          reasonable attorneys&rsquo; fees) arising from your messages or calls, your contact lists, your failure to
          obtain or document consent, or your violation of these Terms or applicable law.
        </p>
        <p>We may suspend or terminate messaging for any account that violates this section, without notice.</p>
      </LegalSection>

      <LegalSection id="email" title="4. Email communications">
        <p>
          Commercial emails from Axiom identify {LEGAL_BUSINESS.entity} as the sender, include our mailing address (
          {LEGAL_BUSINESS.addressLine1}, {LEGAL_BUSINESS.addressLine2}), and contain a working unsubscribe link. We honor
          unsubscribe requests within 10 business days, as required by CAN-SPAM.
        </p>
      </LegalSection>

      <LegalSection id="autopilot" title="5. Autopilot & third-party platforms" body={TERMS_AUTOPILOT_LIABILITY_CLAUSE} />

      <LegalSection id="liability" title="6. Disclaimers & limitation of liability">
        <p>
          Axiom provides software and booking tools only. It is not a party to work performed by Tenants for their
          customers. The services are provided &ldquo;as is.&rdquo; To the fullest extent the law allows,{" "}
          {LEGAL_BUSINESS.entity}&rsquo;s total liability for any claim is limited to the amount you paid us in the 12
          months before the claim.
        </p>
      </LegalSection>

      <LegalSection id="law" title="7. Governing law & changes">
        <p>
          These Terms are governed by the laws of the State of Oregon. We may update these Terms by posting a new
          version on this page with a new effective date. Continued use after an update means you accept it.
        </p>
      </LegalSection>
    </LegalDocument>
  );
}
