import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/(auth)/actions";
import { Wordmark } from "@/components/brand/Wordmark";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { Button } from "@/components/ui";
import { routes } from "@/config/routes";
import { NavigationMenu } from "@/components/layout/NavigationMenu";

export async function Nav() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <header className="app-chrome relative z-20 mx-3 mt-3 grid grid-cols-[1fr_auto] items-center gap-4 rounded-[2rem] bg-surface px-5 py-4 sm:mx-6 sm:mt-5 lg:mx-auto lg:flex lg:w-[calc(100%-3rem)] lg:max-w-6xl lg:justify-between lg:rounded-control">
      <Link
        href={routes.home}
        className="text-link-target w-fit focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
      >
        <Wordmark className="h-auto w-32 sm:w-36" />
      </Link>
      <NavigationMenu>
      <nav aria-label="Primary" className="flex min-w-0 flex-col items-stretch gap-2 font-sans text-sm font-medium text-text-muted lg:flex-row lg:items-center lg:gap-6">
        <Link href={routes.browse} className="text-link-target transition-colors hover:text-accent">
          Browse
        </Link>
        <Link href={routes.pasteAndListen} className="text-link-target transition-colors hover:text-accent">
          Paste & Listen
        </Link>
        <Link
          href={routes.topics.index}
          className="text-link-target transition-colors hover:text-accent"
        >
          Topics
        </Link>
        {user ? (
          <>
            <Link
              href={routes.playlists.index}
              className="text-link-target transition-colors hover:text-accent"
            >
              Playlists
            </Link>
            <form action={signOut}>
              <Button className="-mx-3 uppercase tracking-wide" size="small" type="submit" variant="ghost">
                Sign Out
              </Button>
            </form>
          </>
        ) : (
          <>
            <Link href={routes.login} className="text-link-target transition-colors hover:text-accent">
              Sign In
            </Link>
            <Link
              href={routes.signup}
              className="inline-flex min-h-11 items-center rounded-control bg-accent px-5 text-accent-foreground transition-colors hover:bg-accent-light"
            >
              Sign Up
            </Link>
          </>
        )}
        <ThemeToggle />
      </nav>
      </NavigationMenu>
    </header>
  );
}
