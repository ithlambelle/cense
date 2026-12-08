import { AppHeader } from "@/components/ui/app-header";
import {
  POLICY_INTRO,
  POLICY_SECTIONS,
  POLICY_UPDATED,
  type PolicyBlock,
  type Rich,
} from "@/lib/copy/privacy-policy";
import { ROUTES } from "@/lib/routes";

const LINK =
  "text-violet underline underline-offset-2 hover:text-violet-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function RichText({ text }: { text: Rich }) {
  return text.map((segment, index) =>
    typeof segment === "string" ? (
      segment
    ) : (
      // External pages open in place: the back arrow and the browser's own
      // back return here.
      <a key={index} href={segment.href} className={LINK}>
        {segment.text}
      </a>
    ),
  );
}

function Block({ block }: { block: PolicyBlock }) {
  if (block.kind === "p") {
    return (
      <p className="text-body-m text-indigo-black">
        {block.lead ? <strong className="font-medium text-navy">{block.lead} </strong> : null}
        <RichText text={block.text} />
      </p>
    );
  }
  if (block.kind === "list") {
    return (
      <ul className="flex list-disc flex-col gap-2 pl-5 text-body-m text-indigo-black marker:text-indigo-black/50">
        {block.items.map((item, index) => (
          <li key={index}>
            <RichText text={item} />
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="flex flex-col divide-y divide-indigo-black/10 border-y border-indigo-black/10">
      {block.rows.map((row) => (
        <li key={row.what} className="flex flex-col gap-1 py-3">
          <p className="text-body-m font-medium text-navy">{row.what}</p>
          <p className="text-body-s text-indigo-black">{row.why}</p>
          <p className="text-body-s text-indigo-black/70">Kept by: {row.where}</p>
        </li>
      ))}
    </ul>
  );
}

// The public privacy policy (no Figma frame yet): one readable column in the
// app's type, open signed out. The words live in lib/copy/privacy-policy.ts.
export function PolicyView() {
  return (
    <div className="flex min-h-dvh justify-center bg-background">
      <div className="flex w-full max-w-phone flex-col">
        <AppHeader backHref={ROUTES.welcome} backLabel="Welcome" />
        <main className="flex flex-1 flex-col gap-8 px-6 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-2">
            <h1 className="font-heading text-h2 font-medium text-navy">Privacy Policy</h1>
            <p className="text-body-s text-indigo-black/70">Last updated {POLICY_UPDATED}</p>
            <p className="text-body-m text-indigo-black">
              <RichText text={POLICY_INTRO} />
            </p>
          </div>
          {POLICY_SECTIONS.map((section) => (
            <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="flex flex-col gap-3">
              <h2 id={`${section.id}-title`} className="font-heading text-h5 font-medium text-navy">
                {section.title}
              </h2>
              {section.blocks.map((block, index) => (
                <Block key={index} block={block} />
              ))}
            </section>
          ))}
        </main>
      </div>
    </div>
  );
}
