import { type Metadata } from "next";

import { PasteAndListen } from "@/app/listen/(components)/PasteAndListen";

export const metadata: Metadata = {
  title: "Paste & Listen",
  description: "Listen to text you paste using the OneScripture player.",
};

export default function ListenPage() {
  return (
    <section className="flex flex-1 flex-col px-4 py-14 sm:px-6 md:py-20">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-8">
        <div>
          <p className="editorial-kicker">Private listening</p>
          <h1 className="display-heading mt-5 text-text-primary">Paste & Listen</h1>
          <p className="mt-5 max-w-2xl font-sans text-lg leading-8 text-text-muted">
            Turn text you provide into audio, then pause, seek, or repeat it for as long as this page stays open.
          </p>
        </div>
        <PasteAndListen />
      </div>
    </section>
  );
}
