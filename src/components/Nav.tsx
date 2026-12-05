import Link from "next/link";
import { Logo } from "./Logo";

const links = [
  { href: "/#studio", label: "Studio" },
  { href: "/#how", label: "How it works" },
  { href: "/#library", label: "Library" },
];

export function Nav() {
  return (
    <header className="fixed inset-x-0 top-4 z-50 px-4 sm:px-6">
      <nav className="mx-auto flex max-w-[1240px] items-center gap-10 rounded-[22px] border border-line bg-black/70 px-5 py-3 backdrop-blur-xl">
        <Link href="/" aria-label="Lectura home">
          <Logo />
        </Link>
        <div className="hidden items-center gap-7 text-[0.92rem] text-muted md:flex">
          {links.map((l, i) => (
            <Link key={l.href} href={l.href} className="group flex items-baseline gap-1.5 transition-colors hover:text-ink">
              <span className="tc !text-[0.65rem] transition-colors group-hover:!text-teal">0{i + 1}</span>
              {l.label}
            </Link>
          ))}
        </div>
        <Link href="/#studio" className="pill pill-light ml-auto !py-2 text-sm">
          New video
        </Link>
      </nav>
    </header>
  );
}
