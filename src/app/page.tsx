import type { CSSProperties } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { FloatingButtons } from "@/features/landing/components/floating-buttons";
import { RestaurantStage } from "@/features/landing/components/restaurant-stage";
import { CARD, HEADLINE, TOUR } from "@/features/landing/content";
import { cn } from "@/lib/utils";
import "@/features/landing/landing.css";

export default function HomePage() {
  return (
    <RestaurantStage>
      <header className="absolute inset-x-0 top-0 z-20">
        <div className="mx-auto flex w-full max-w-[120rem] items-center justify-between px-5 py-4 sm:px-10 sm:py-6">
          <Logo />
          <nav className="flex items-center gap-1 sm:gap-2">
            <Button asChild variant="ghost" size="sm" className="max-[359px]:px-1">
              <Link href="/me">Customer login</Link>
            </Button>
            <Button asChild variant="ghost" size="sm" className="max-[359px]:px-1">
              <Link href="/login">Staff sign in</Link>
            </Button>
            {/* On phones the "Set up your restaurant" button just below goes to the same page. */}
            <Button asChild size="sm" className="hidden sm:inline-flex">
              <Link href="/signup">Create account</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main>
        <section data-stop className="mx-auto flex min-h-svh w-full max-w-[120rem] items-start px-5 pt-24 sm:px-10 lg:items-center lg:pt-16">
          <div className="hero-copy max-w-xl">
            <h1 className="font-display text-4xl leading-[1.12] font-bold sm:text-[2.75rem] lg:text-[clamp(2.25rem,2.9vw,3.5rem)]">
              <span className="sr-only">Run every {HEADLINE.slice(0, -1).join(", ")} and {HEADLINE.at(-1)} from one place.</span>
              <span aria-hidden="true">
                Run every
                <span className="roll text-primary" style={{ "--words": HEADLINE.length } as CSSProperties}>
                  {HEADLINE.map((word, i) => (
                    <span key={word} style={{ "--i": i } as CSSProperties}>
                      {word}
                    </span>
                  ))}
                </span>
                from one place.
              </span>
            </h1>
            <p className="text-foreground/75 mt-5 max-w-md text-base leading-relaxed sm:text-lg lg:max-w-[28vw]">
              Dinezoq runs the whole restaurant: ordering, kitchen, service, billing and stock. Scroll to follow one order
              through the evening.
            </p>
            <div className="mt-7 flex flex-wrap gap-2 sm:gap-3">
              <Button asChild size="lg" className="h-12 rounded-xl px-4 sm:px-6 sm:text-base">
                <Link href="/signup">Set up your restaurant</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-12 rounded-xl px-4 sm:px-6 sm:text-base">
                <a href="#menu">See every feature</a>
              </Button>
            </div>
          </div>
        </section>

        <ol aria-label="One evening with Dinezoq">
          {TOUR.map((stop) => (
            <li
              key={stop.title}
              data-stop
              className="mx-auto flex min-h-[150svh] w-full max-w-[90rem] items-end px-4 pb-[36svh] sm:px-10 lg:items-center lg:pb-0"
            >
              <div className={cn("docket-wrap w-full max-w-md sm:mx-auto lg:mx-0", stop.side === "right" && "lg:ml-auto")}>
                <article className="docket px-6 pt-5 sm:px-8 sm:pt-7">
                  <p className="flex items-baseline justify-between gap-4 border-b-2 border-dashed border-[#232320]/20 pb-3 text-sm font-medium">
                    <span>{stop.place}</span>
                    <time className="tabular">{stop.time}</time>
                  </p>
                  <h2 className="font-display mt-4 text-2xl leading-tight font-semibold text-balance sm:text-3xl">{stop.title}</h2>
                  <p className="mt-2.5 text-base leading-relaxed text-[#232320]/80">{stop.body}</p>
                  <ul className="mt-4 grid gap-2 text-sm leading-snug sm:text-base">
                    {stop.points.map((p) => (
                      <li key={p} className="flex gap-3">
                        <span aria-hidden="true" className="mt-[0.45em] size-1.5 shrink-0 bg-[#c74314]" />
                        {p}
                      </li>
                    ))}
                  </ul>
                </article>
              </div>
            </li>
          ))}
        </ol>

        <section id="menu" data-stop aria-labelledby="menu-title" className="mx-auto w-full max-w-[84rem] scroll-mt-4 px-4 py-24 sm:px-10 sm:py-32">
          <h2 id="menu-title" className="font-display text-center text-4xl font-bold text-balance sm:text-5xl">
            Everything on the menu
          </h2>
          <p className="text-foreground/80 mx-auto mt-4 max-w-md text-center text-base leading-relaxed sm:text-lg">
            All of it works together, on the phones, tablets and computers you already have.
          </p>
          <div className="menu-card mt-12 grid gap-4 sm:mt-16 lg:grid-cols-3 lg:gap-0">
            {CARD.map(({ course, items }) => (
              <section key={course} className="menu-panel px-6 py-9 sm:px-10 sm:py-12">
                <h3 className="font-display border-b-4 border-double border-[#c74314] pb-4 text-2xl font-semibold">{course}</h3>
                <dl className="mt-6 grid gap-4">
                  {items.map(([name, detail]) => (
                    <div key={name}>
                      <dt className="text-base font-semibold">{name}</dt>
                      <dd className="text-sm leading-snug text-[#232320]/75">{detail}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </section>

        <section data-stop className="mx-auto flex min-h-svh w-full max-w-[120rem] flex-col items-start px-5 pt-24 sm:px-10 lg:justify-center lg:pt-0">
          <h2 className="font-display max-w-xl text-4xl leading-[1.08] font-bold text-balance sm:text-[2.75rem] lg:max-w-[34vw] lg:text-[clamp(2.25rem,2.9vw,3.5rem)]">Open tomorrow on Dinezoq.</h2>
          <p className="text-foreground/80 mt-4 max-w-md text-base leading-relaxed sm:text-lg lg:max-w-[27vw]">
            Create your account, add your menu and print the codes for your tables.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button asChild size="lg" className="h-12 rounded-xl px-6 text-base">
              <Link href="/signup">Create your account</Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="text-foreground/80 absolute inset-x-0 bottom-0">
        <div className="mx-auto flex w-full max-w-[120rem] flex-wrap items-center justify-between gap-x-6 gap-y-1 py-5 pr-36 pl-5 text-sm sm:py-6 sm:pr-28 sm:pl-10">
          <span>
            Dinezoq<span className="max-sm:hidden">, the restaurant operating system</span>
          </span>
          <span className="flex gap-5">
            <Link href="/me" className="underline-offset-4 hover:underline">Customer login</Link>
            <Link href="/login" className="underline-offset-4 hover:underline">Staff sign in</Link>
          </span>
        </div>
      </footer>
      <FloatingButtons />
    </RestaurantStage>
  );
}
